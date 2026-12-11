import { vi } from 'vitest';

vi.mock('echarts-for-react/lib/core', async () => {
  const module = await import('./mocks/echarts-for-react.tsx');
  return { default: module.default };
});
