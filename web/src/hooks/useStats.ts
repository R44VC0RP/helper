import { useQuery } from '@tanstack/react-query';
import { fetchStats } from '../api';
import { queryKeys } from './queryKeys';

export function useStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: fetchStats,
    staleTime: 60_000,
  });
}
