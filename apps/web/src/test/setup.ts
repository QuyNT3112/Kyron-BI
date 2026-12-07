import '@testing-library/jest-dom/vitest';

// Mock ResizeObserver for ECharts / ReactGridLayout in jsdom
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as any).ResizeObserver = MockResizeObserver;
