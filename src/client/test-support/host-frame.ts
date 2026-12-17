// Test fixture. Import it before any app module: it makes the test process look
// like the editor is open inside an embedding host frame (a parent window that
// differs from the app's own, and a session that has every host flag set).
// Whatever the app posts to that host is recorded in `hostMessages`, so a test
// can prove the standalone editor talks to no host at all.

export const hostMessages: unknown[] = [];

const parent = {
  postMessage(message: unknown) {
    hostMessages.push(message);
  },
};

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    parent,
    location: { search: "", pathname: "/", hash: "" },
    sessionStorage: { getItem: () => "1", setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
  },
});
