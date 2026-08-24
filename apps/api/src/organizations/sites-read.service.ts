import { Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import { DatabaseService } from '../database/database.service.js';

export interface SiteSummary {
  id: string;
  name: string;
  origin: string;
  status: string;
  createdAt: Date;
}

@Injectable()
export class SitesReadService {
  constructor(private readonly database: DatabaseService) {}

  async list(organizationId: string, userId: string): Promise<SiteSummary[]> {
    return this.database.client.site.findMany({
      where: { organizationId, organization: { memberships: { some: { userId } } } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, origin: true, status: true, createdAt: true },
    });
  }

  async get(organizationId: string, siteId: string, userId: string) {
    const site = await this.database.client.site.findFirst({
      where: {
        id: siteId,
        organizationId,
        organization: { memberships: { some: { userId } } },
      },
      select: { id: true, name: true, origin: true, status: true, createdAt: true },
    });
    if (!site) {
      throw new AppException(404, {
        code: 'RESOURCE_NOT_FOUND',
        title: 'Site not found',
        detail: 'The site could not be found.',
      });
    }
    return site;
  }
}
