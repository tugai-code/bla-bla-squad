import type { ParticipantState } from '@bla-bla-squad/shared';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

export function ParticipantAvatar({ participant, compact = false }: {
  participant: ParticipantState;
  compact?: boolean;
}) {
  const initials = participant.name.trim().slice(0, 2).toUpperCase() || 'BS';
  return (
    <Avatar
      className={cn(
        'rounded-2xl transition-shadow',
        compact ? 'size-10' : 'size-16',
        participant.speaking && 'speaking-ring',
      )}
      style={{ backgroundColor: participant.color }}
    >
      <AvatarFallback
        className={cn('rounded-2xl text-white', compact ? 'text-xs' : 'text-lg')}
        style={{ backgroundColor: participant.color }}
      >
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
