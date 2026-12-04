import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import { DB, type Database } from '../database/database.module.js';
import { confirmedEmail } from '../applications/confirmed-email.js';
import { canSeePosting } from '../job-assignments/posting-access.js';
import { applications, resumes } from '../database/schema.js';
import {
  cleanFileName,
  isPdf,
  RESUME_MAX_BYTES,
  RESUME_MIME_TYPE,
  type UploadedResumeFile,
} from './resume-file.js';
import { ResumeEvents } from './resume-events.js';
import { ResumeStorage } from './resume-storage.js';
import { ResumeTextService } from './resume-text.service.js';

/** Every column except where the file is, which only downloads need. */
const resumeInfo = {
  id: resumes.id,
  application_id: resumes.application_id,
  file_url: resumes.file_url,
  file_name: resumes.file_name,
  mime_type: resumes.mime_type,
  size_bytes: resumes.size_bytes,
  uploaded_at: resumes.uploaded_at,
};

@Injectable()
export class ResumesService {
  private readonly logger = new Logger(ResumesService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly resumeText: ResumeTextService,
    private readonly storage: ResumeStorage,
    private readonly events: ResumeEvents,
  ) {}

  /**
   * Checks the file, stores it, then reads its text for AI screening.
   * Each application has one resume, added by the applicant who sent it
   * (matched on their account email). The PDF goes to Appwrite when it is
   * set up, otherwise into the database.
   */
  async upload(
    applicationId: number,
    file: UploadedResumeFile | undefined,
    owner: AuthUser,
  ) {
    if (!file || file.size === 0) {
      throw new BadRequestException('Invalid or missing resume document.');
    }
    if (file.size > RESUME_MAX_BYTES) {
      throw new BadRequestException('The resume must be 5 MB or smaller.');
    }
    if (!isPdf(file.buffer)) {
      throw new BadRequestException('Upload a PDF file.');
    }

    const application = await this.db.query.applications.findFirst({
      where: eq(applications.id, applicationId),
      columns: { id: true },
      with: {
        resume: { columns: { id: true } },
        profile: { columns: { email: true } },
      },
    });
    // Someone else's application looks the same as a missing one, and so
    // does every application until the owner confirms their email.
    const ownerEmail = await confirmedEmail(this.db, owner);
    const isOwner =
      !!ownerEmail &&
      application?.profile?.email.toLowerCase() === ownerEmail.toLowerCase();
    if (!application || !isOwner) {
      throw new NotFoundException('Application not found.');
    }
    if (application.resume) {
      throw new ConflictException(
        'A resume was already uploaded for this application.',
      );
    }

    const fileName = cleanFileName(file.originalname);
    const fileId = this.storage.isEnabled() ? this.storage.newFileId() : null;
    if (fileId) await this.storage.upload(fileId, file.buffer, fileName);

    const saved = await this.db
      .transaction(async (tx) => {
        const [created] = await tx
          .insert(resumes)
          .values({
            application_id: applicationId,
            file_url: '',
            file_name: fileName,
            mime_type: RESUME_MIME_TYPE,
            size_bytes: file.size,
            storage_file_id: fileId,
            data: fileId ? null : file.buffer,
          })
          .returning({ id: resumes.id });
        // The download link needs the new id, so it is set right after insert.
        const [updated] = await tx
          .update(resumes)
          .set({ file_url: `/api/resumes/${created.id}/file` })
          .where(eq(resumes.id, created.id))
          .returning(resumeInfo);
        return updated;
      })
      .catch(async (err: unknown) => {
        // Don't leave a file in the bucket that no resume points to.
        if (fileId) await this.removeQuietly(fileId);
        throw err;
      });

    // The file is already saved, so a failure here must not fail the upload:
    // screening reads the text again when it is missing.
    await this.resumeText
      .extractAndSave({ id: saved.id, data: file.buffer })
      .catch((err: unknown) =>
        this.logger.error(`Resume ${saved.id}: text not saved`, err),
      );
    // Starts AI screening in the background; the upload doesn't wait.
    this.events.uploaded(applicationId);
    return saved;
  }

  /** Cleanup after a failed save; a failure here is only logged. */
  private async removeQuietly(fileId: string): Promise<void> {
    await this.storage
      .remove(fileId)
      .catch((err: unknown) =>
        this.logger.error(`File ${fileId}: not removed`, err),
      );
  }

  /**
   * The file bytes and what to call them, for staff downloads. Recruiters get
   * 404 for resumes outside the postings they are assigned to.
   */
  async getFile(id: number, user: AuthUser) {
    const [row] = await this.db
      .select({
        file_name: resumes.file_name,
        mime_type: resumes.mime_type,
        storage_file_id: resumes.storage_file_id,
        data: resumes.data,
        job_posting_id: applications.job_posting_id,
      })
      .from(resumes)
      .innerJoin(applications, eq(applications.id, resumes.application_id))
      .where(eq(resumes.id, id));
    if (!row || !(await canSeePosting(this.db, user, row.job_posting_id))) {
      throw new NotFoundException('Resume not found.');
    }
    const data = await this.storage.read(row);
    return { file_name: row.file_name, mime_type: row.mime_type, data };
  }
}
