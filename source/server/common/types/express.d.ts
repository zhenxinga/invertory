import 'express';

declare global {
  namespace Express {
    interface Request {
      userContext?: {
        userId: string;
        tenantId: string;
        appId: string;
        env: 'runtime' | string;
        userName?: string;
        userNameEn?: string;
        userNameI18n?: Record<string, string>;
        roles?: string[];
      };
    }
  }
}

export {};
