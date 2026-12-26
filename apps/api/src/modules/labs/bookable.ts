/** 核验环节已取消：只看是否软删与是否开放。 */
export function isBookable(lab: {
  deletedAt?: Date | null;
  openStatus: string;
}): boolean {
  return !lab.deletedAt && lab.openStatus === "open";
}
