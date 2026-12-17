export function createMockNotification({
  permission = "granted",
  onConstruct = null,
  requestPermission = null
} = {}) {
  const MockNotification = function MockNotification(...args) {
    if (typeof onConstruct === "function") onConstruct(...args);
  };
  MockNotification.permission = permission;
  if (typeof requestPermission === "function") {
    MockNotification.requestPermission = (...args) => requestPermission(MockNotification, ...args);
  }
  return MockNotification;
}

export function installMockNotification({
  permission = "granted",
  onConstruct = null,
  requestPermission = null,
  windowObj = null,
  href = "https://amli.local/"
} = {}) {
  const MockNotification = createMockNotification({ permission, onConstruct, requestPermission });
  globalThis.Notification = MockNotification;
  if (windowObj && typeof windowObj === "object") {
    windowObj.Notification = MockNotification;
    globalThis.window = windowObj;
  } else {
    globalThis.window = { location: { href }, Notification: MockNotification };
  }
  return MockNotification;
}

export function createMockCaches(options = {}) {
  const hitUrl = typeof options === "boolean" ? options : (options.hitUrl !== false);
  const fakeCache = {
    async match() {
      if (!hitUrl) return undefined;
      return { ok: true, status: 200 };
    },
    async put() {},
    async keys() { return []; },
    async delete() { return true; }
  };
  return {
    async open() { return fakeCache; }
  };
}
