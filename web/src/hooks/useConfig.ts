import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchConfig, updateConfig } from '../api';
import { queryKeys } from './queryKeys';

export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config.all,
    queryFn: fetchConfig,
  });
}

export function useUpdateConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) => updateConfig(key, value),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.config.all });
    },
  });
}
