import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApprovals, approveAction, rejectAction } from '../api';
import { queryKeys } from './queryKeys';

export function useApprovals(status?: string) {
  return useQuery({
    queryKey: queryKeys.approvals.list(status),
    queryFn: () => fetchApprovals(status),
  });
}

export function useApproveAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => approveAction(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.approvals.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useRejectAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => rejectAction(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.approvals.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}
