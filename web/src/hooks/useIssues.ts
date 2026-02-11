import { useQuery } from '@tanstack/react-query';
import { fetchIssues, fetchIssue } from '../api';
import { queryKeys } from './queryKeys';

export function useIssues(status?: string, search?: string) {
  return useQuery({
    queryKey: queryKeys.issues.list({ status, search }),
    queryFn: () => fetchIssues(status, search),
  });
}

export function useIssue(number: number) {
  return useQuery({
    queryKey: queryKeys.issues.detail(number),
    queryFn: () => fetchIssue(number),
    enabled: number > 0,
  });
}
