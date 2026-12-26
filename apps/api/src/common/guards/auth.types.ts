export type AuthUser = {
  id: string;
  role: "admin" | "teacher" | "student";
  name: string;
  tokenVer: number;
  mustChangePassword: boolean;
  kioskSessionId?: string;
};
