import React, { useState, useEffect } from 'react';
import { Zap, AlertTriangle } from 'lucide-react';

export default function EmergencySlaBadge({
  isEmergency,
  status,
  createdAt,
  estimatedMins = 15,
  compact = false
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isTerminal = status === 'Delivered' || status === 'Cancelled';

  useEffect(() => {
    if (!isEmergency || isTerminal) return undefined;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, [isEmergency, isTerminal]);

  if (!isEmergency || isTerminal) return null;

  const createdMs = createdAt ? new Date(createdAt).getTime() : NaN;
  if (!Number.isFinite(createdMs)) {
    return (
      <span className="px-2 py-0.5 bg-kumkum text-paper rounded-full text-[10px] font-bold inline-flex items-center gap-1">
        <Zap className="w-3 h-3 fill-paper" />
        <span>{compact ? `${estimatedMins}m SLA` : `${estimatedMins}-Min Express SLA`}</span>
      </span>
    );
  }

  const deadlineMs = createdMs + estimatedMins * 60 * 1000;
  const diffMins = Math.ceil((deadlineMs - nowMs) / 60000);
  const isOverdue = diffMins <= 0;

  return (
    <span
      className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
        isOverdue
          ? 'bg-kumkum text-paper animate-pulse'
          : 'bg-saffron-gradient text-ink border border-saffron-base/60'
      }`}
      title={`Target dispatch window: ${estimatedMins} mins`}
    >
      {isOverdue ? <AlertTriangle className="w-3 h-3" /> : <Zap className="w-3 h-3 fill-ink" />}
      <span>
        {isOverdue
          ? `SLA +${Math.abs(diffMins)}m overdue`
          : `${diffMins}m SLA left`}
      </span>
    </span>
  );
}
