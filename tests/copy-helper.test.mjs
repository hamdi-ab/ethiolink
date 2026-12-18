import test from "node:test";
import assert from "node:assert/strict";
import { copyToClipboardWithTelemetry } from "../src/lib/copy-helper.ts";

function createMockNavigator(clipboard) {
  return {
    clipboard,
  };
}

function createMockDocument(execCommandResult = true, createElementFn) {
  const mockBody = {
    appendChild: () => {},
    removeChild: () => {},
  };

  return {
    body: mockBody,
    createElement: createElementFn || ((tagName) => {
      if (tagName === "textarea") {
        return {
          value: "",
          style: {},
          select: () => {},
          parentNode: mockBody,
        };
      }
      return {};
    }),
    execCommand: () => execCommandResult,
  };
}

test("copy-helper: primary Clipboard API succeeds - calls onSuccess and returns true", async () => {
  let successCalled = false;
  const mockClipboard = {
    writeText: async () => {},
  };

  const mockNavigator = createMockNavigator(mockClipboard);
  const mockDocument = createMockDocument();

  const result = await copyToClipboardWithTelemetry("test-code", () => {
    successCalled = true;
  }, { navigator: mockNavigator, document: mockDocument });

  assert.equal(result, true, "Should return true on successful copy");
  assert.equal(successCalled, true, "Should call onSuccess callback");
});

test("copy-helper: primary Clipboard API fails, fallback succeeds - calls onSuccess and returns true", async () => {
  let successCalled = false;
  let execCommandCalled = false;
  let fallbackTried = false;

  const mockClipboard = {
    writeText: async () => {
      throw new Error("Clipboard API not available");
    },
  };

  // Don't pass custom createElementFn - use default which returns proper textarea
  const mockDocument = createMockDocument(true);
  // Override execCommand to track calls
  mockDocument.execCommand = () => {
    execCommandCalled = true;
    return true;
  };
  
  // Track if fallback is attempted
  const originalCreateElement = mockDocument.createElement;
  mockDocument.createElement = (tagName) => {
    if (tagName === "textarea") {
      fallbackTried = true;
    }
    return originalCreateElement(tagName);
  };

  const mockNavigator = createMockNavigator(mockClipboard);

  const result = await copyToClipboardWithTelemetry("test-code", () => {
    successCalled = true;
  }, { navigator: mockNavigator, document: mockDocument });

  assert.equal(result, true, "Should return true when fallback succeeds");
  assert.equal(successCalled, true, "Should call onSuccess callback");
  assert.equal(execCommandCalled, true, "Should call execCommand");
  assert.equal(fallbackTried, true, "Should attempt fallback");
});

test("copy-helper: primary fails, fallback returns false - does not call onSuccess, returns false", async () => {
  let successCalled = false;
  const mockClipboard = {
    writeText: async () => {
      throw new Error("Clipboard API not available");
    },
  };

  const mockDocument = createMockDocument(false);
  const mockNavigator = createMockNavigator(mockClipboard);

  const result = await copyToClipboardWithTelemetry("test-code", () => {
    successCalled = true;
  }, { navigator: mockNavigator, document: mockDocument });

  assert.equal(result, false, "Should return false when both methods fail");
  assert.equal(successCalled, false, "Should not call onSuccess callback");
});

test("copy-helper: primary fails, fallback throws - does not call onSuccess, returns false", async () => {
  let successCalled = false;
  const mockClipboard = {
    writeText: async () => {
      throw new Error("Clipboard API not available");
    },
  };

  const mockDocument = createMockDocument(true, () => {
    throw new Error("execCommand failed");
  });
  const mockNavigator = createMockNavigator(mockClipboard);

  const result = await copyToClipboardWithTelemetry("test-code", () => {
    successCalled = true;
  }, { navigator: mockNavigator, document: mockDocument });

  assert.equal(result, false, "Should return false when fallback throws");
  assert.equal(successCalled, false, "Should not call onSuccess callback");
});

test("copy-helper: fallback textarea is cleaned up even when fallback throws", async () => {
  const mockClipboard = {
    writeText: async () => {
      throw new Error("Clipboard API not available");
    },
  };

  let textareaRemoved = false;
  let execCommandCalled = false;
  let appendChildCalled = false;
  const mockTextarea = {
    value: "",
    style: {},
    select: () => {},
    parentNode: {
      removeChild: () => {
        textareaRemoved = true;
      },
    },
  };

  const mockDocument = createMockDocument(true);
  mockDocument.createElement = (tagName) => {
    if (tagName === "textarea") {
      return mockTextarea;
    }
    return {};
  };
  const originalAppendChild = mockDocument.body.appendChild;
  mockDocument.body.appendChild = (node) => {
    appendChildCalled = true;
    return originalAppendChild(node);
  };
  mockDocument.execCommand = () => {
    execCommandCalled = true;
    throw new Error("execCommand failed");
  };

  const mockNavigator = createMockNavigator(mockClipboard);

  await copyToClipboardWithTelemetry("test-code", () => {}, { navigator: mockNavigator, document: mockDocument });

  assert.equal(appendChildCalled, true, "Should append textarea to body");
  assert.equal(execCommandCalled, true, "Should call execCommand");
  assert.equal(textareaRemoved, true, "Should clean up textarea even when execCommand throws");
});

test("copy-helper: no duplicate onSuccess calls when both methods attempted", async () => {
  let successCallCount = 0;
  const mockClipboard = {
    writeText: async () => {
      throw new Error("Clipboard API not available");
    },
  };

  const mockDocument = createMockDocument(true);
  const mockNavigator = createMockNavigator(mockClipboard);

  await copyToClipboardWithTelemetry("test-code", () => {
    successCallCount++;
  }, { navigator: mockNavigator, document: mockDocument });

  assert.equal(successCallCount, 1, "Should call onSuccess exactly once");
});