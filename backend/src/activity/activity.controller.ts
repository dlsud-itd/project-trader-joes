import { Controller, Get, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator.js';
import {
  activityWorkbook,
  exportFileName,
  XLSX_TYPE,
} from './activity-export.js';
import { ActivityQuery } from './activity-query.dto.js';
import { ActivityService } from './activity.service.js';

@ApiTags('Activity')
@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  /**
   * GET /api/activity — the audit log across all applicants, newest first,
   * 50 at a time. Managers only. Filter by staff member, posting, kind,
   * and dates; page with `before`.
   */
  @ApiBearerAuth()
  @Roles('manager')
  @Get()
  list(@Query() query: ActivityQuery) {
    return this.activity.list(query);
  }

  /**
   * GET /api/activity/export — the same filters as the list, as a formatted
   * Excel file (newest first, up to 5,000 rows; paging is ignored).
   * `X-Rows-Left-Out: true` says there were more. Managers only.
   */
  @ApiBearerAuth()
  @Roles('manager')
  @Get('export')
  async export(
    @Query() query: ActivityQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { rows, left_out } = await this.activity.exportRows(query);
    res.setHeader('X-Rows-Left-Out', String(left_out));
    return new StreamableFile(activityWorkbook(rows), {
      type: XLSX_TYPE,
      disposition: `attachment; filename="${exportFileName(new Date())}"`,
    });
  }
}
