import { Injectable, Logger } from '@nestjs/common';

type Listener = (applicationId: number) => void | Promise<void>;

/**
 * Tells other parts of the API that a resume was uploaded, without the
 * resumes module depending on them (AI screening already depends on it).
 */
@Injectable()
export class ResumeEvents {
  private readonly logger = new Logger(ResumeEvents.name);
  private readonly listeners = new Set<Listener>();

  onUploaded(listener: Listener): void {
    this.listeners.add(listener);
  }

  /** Runs every listener; one that fails is only logged. */
  uploaded(applicationId: number): void {
    for (const listener of this.listeners) {
      Promise.resolve()
        .then(() => listener(applicationId))
        .catch((err: unknown) =>
          this.logger.error(
            `Application ${applicationId}: after-upload step failed. ` +
              (err instanceof Error ? err.message : String(err)),
          ),
        );
    }
  }
}
