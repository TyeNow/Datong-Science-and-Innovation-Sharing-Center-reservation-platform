import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";

@Injectable()
export class LabsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(where: Prisma.LabWhereInput, skip: number, take: number) {
    return Promise.all([
      this.prisma.lab.findMany({
        where,
        include: { aliases: true },
        orderBy: { createdAt: "desc" },
        skip,
        take,
      }),
      this.prisma.lab.count({ where }),
    ]);
  }

  findById(id: string) {
    return this.prisma.lab.findFirst({
      where: { id, deletedAt: null },
      include: { aliases: true },
    });
  }

  create(data: Prisma.LabCreateInput) {
    return this.prisma.lab.create({ data, include: { aliases: true } });
  }

  update(id: string, data: Prisma.LabUpdateInput) {
    return this.prisma.lab.update({ where: { id }, data, include: { aliases: true } });
  }
}
