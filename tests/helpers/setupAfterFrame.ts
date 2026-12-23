import { vi } from 'vitest'

// Work that waits for a frame runs at once, so a test finds the whole screen after it mounts. A test
// of the waiting itself (tests/features/settingsFirstFrame.test.ts) mocks the module its own way.
vi.mock('@/lib/afterFrame', () => ({
  afterFrame: (work: () => void) => {
    work()
    return () => undefined
  },
}))
