import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../api';
import { queryKeys } from './queryKeys';

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: fetchHealth,
    refetchInterval: 60_000,
  });
}
