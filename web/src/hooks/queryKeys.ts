export const queryKeys = {
  issues: {
    all: ['issues'] as const,
    list: (filters: { status?: string; search?: string }) =>
      ['issues', filters] as const,
    detail: (number: number) => ['issues', 'detail', number] as const,
  },
  users: {
    all: ['users'] as const,
    list: (filters: { trustLevel?: string; search?: string }) =>
      ['users', filters] as const,
    detail: (login: string) => ['users', 'detail', login] as const,
  },
  approvals: {
    all: ['approvals'] as const,
    list: (status?: string) => ['approvals', { status }] as const,
  },
  config: {
    all: ['config'] as const,
  },
  health: ['health'] as const,
  stats: ['stats'] as const,
};
