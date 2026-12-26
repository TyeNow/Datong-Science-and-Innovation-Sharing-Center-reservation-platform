import { Injectable } from "@nestjs/common";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { UpsertFeatureFlagDto } from "./dto/upsert-feature-flag.dto";

@Injectable()
export class FeatureFlagsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser) {
    const flags = await this.prisma.featureFlag.findMany();
    return flags.map((f) => {
      const rollouts = (f.rollouts || {}) as { user_ids?: string[]; percentage?: number };
      const enabled =
        f.enabled ||
        (rollouts.user_ids || []).includes(actor.id) ||
        (typeof rollouts.percentage === "number" && hashPct(actor.id) < rollouts.percentage);
      return { key: f.key, enabled, rollouts: f.rollouts };
    });
  }

  async upsert(body: UpsertFeatureFlagDto) {
    return this.prisma.featureFlag.upsert({
      where: { key: body.key },
      update: { enabled: body.enabled, rollouts: (body.rollouts || {}) as never },
      create: { key: body.key, enabled: body.enabled, rollouts: (body.rollouts || {}) as never },
    });
  }
}

function hashPct(id: string): number {
  let n = 0;
  for (let i = 0; i < id.length; i += 1) n = (n + id.charCodeAt(i) * (i + 1)) % 100;
  return n;
}
