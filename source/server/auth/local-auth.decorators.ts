import { SetMetadata } from '@nestjs/common';

export const LOCAL_AUTH_REQUIRED = 'local-auth:required';
export const LOCAL_AUTH_ROLES = 'local-auth:roles';

/** Require a valid locally signed session cookie for this route. */
export const NeedLogin = () => SetMetadata(LOCAL_AUTH_REQUIRED, true);

/** Require at least one of the listed roles. This also requires a login. */
export const CanRole = (roles: string[]) => SetMetadata(LOCAL_AUTH_ROLES, roles);
