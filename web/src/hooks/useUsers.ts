import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchUsers, fetchUser, addUserNote, adjustKarma } from '../api';
import { queryKeys } from './queryKeys';

export function useUsers(trustLevel?: string, search?: string) {
  return useQuery({
    queryKey: queryKeys.users.list({ trustLevel, search }),
    queryFn: () => fetchUsers(trustLevel, search),
  });
}

export function useUser(login: string) {
  return useQuery({
    queryKey: queryKeys.users.detail(login),
    queryFn: () => fetchUser(login),
    enabled: !!login,
  });
}

export function useAddUserNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ login, data }: { login: string; data: { author: string; content: string; note_type: string } }) =>
      addUserNote(login, data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: queryKeys.users.detail(variables.login) });
    },
  });
}

export function useAdjustKarma() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ login, data }: { login: string; data: { delta: number; reason: string } }) =>
      adjustKarma(login, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
