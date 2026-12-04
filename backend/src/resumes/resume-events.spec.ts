import { ResumeEvents } from './resume-events.js';

describe('ResumeEvents', () => {
  it('tells every listener, even when one fails', async () => {
    const events = new ResumeEvents();
    const seen: number[] = [];
    events.onUploaded(() => {
      throw new Error('boom');
    });
    events.onUploaded((id) => {
      seen.push(id);
    });

    expect(() => events.uploaded(42)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([42]);
  });
});
