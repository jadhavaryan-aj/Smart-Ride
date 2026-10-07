import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CheckCheck, SendHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi, useProfile } from '@/app/providers';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-controls';
import { UserAvatar } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { rideRules } from '@/config/rules';
import { qk } from '@/hooks/queryKeys';
import { toUserMessage } from '@/lib/errors';
import { formatDateLabel, formatTime, isSameLocalDay } from '@/lib/time';
import type { ID, Message } from '@/types/domain';
import { cn } from '@/utils/cn';
import { Skeleton } from '@/components/ui/primitives';

const QUICK_REPLIES = ['Where should I pick you up?', 'I’m near the main gate.', 'Running 5 minutes late.'];
const PAGE = 30;

function useOnline(rideId: ID, threadUserId: ID, counterpartId: ID | undefined) {
  const api = useApi();
  const profile = useProfile();
  const [online, setOnline] = useState<ID[]>([]);
  useEffect(() => api.realtime.joinPresence(`thread:${rideId}:${threadUserId}`, profile.id, setOnline), [api, rideId, threadUserId, profile.id]);
  if (!counterpartId) return { online: false, simulated: false };
  const real = online.includes(counterpartId);
  const simulated = !real && (api.demo?.isSimulatedOnline(counterpartId) ?? false);
  return { online: real || simulated, simulated };
}

export function ChatThread({ rideId, threadUserId }: { rideId: ID; threadUserId: ID }) {
  const api = useApi();
  const profile = useProfile();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const query = useInfiniteQuery({
    queryKey: qk.thread(rideId, threadUserId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.messages.getThread(rideId, threadUserId, { before: pageParam, limit: PAGE }),
    getNextPageParam: (last) => (last.hasMore ? last.messages[0]?.createdAt : undefined),
    refetchInterval: 30_000,
  });

  const latest = query.data?.pages[0];
  const thread = latest?.thread;
  const messages = useMemo<Message[]>(() => (query.data ? [...query.data.pages].reverse().flatMap((page) => page.messages) : []), [query.data]);
  const counterpart = thread?.counterpart;
  const presence = useOnline(rideId, threadUserId, counterpart?.id);

  // Other tab/person marked messages read, or sent a new one.
  useEffect(
    () =>
      api.realtime.subscribe({ type: 'thread', rideId, threadUserId }, () => {
        void queryClient.invalidateQueries({ queryKey: qk.thread(rideId, threadUserId) });
      }),
    [api, queryClient, rideId, threadUserId],
  );

  // Mark incoming messages as read while the conversation is open and visible.
  const unread = thread?.unread ?? 0;
  useEffect(() => {
    if (unread === 0 || document.visibilityState === 'hidden') return;
    void api.messages.markRead(rideId, threadUserId).then(() => {
      void queryClient.invalidateQueries({ queryKey: qk.threads });
      void queryClient.invalidateQueries({ queryKey: qk.unreadMessages });
      void queryClient.invalidateQueries({ queryKey: qk.unreadNotifications });
      void queryClient.invalidateQueries({ queryKey: qk.notifications });
    });
  }, [api, queryClient, rideId, threadUserId, unread, messages.length]);

  useLayoutEffect(() => {
    if (stickToBottom.current) bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, query.isPending]);

  const send = useMutation({
    mutationFn: (body: string) => api.messages.send(rideId, threadUserId, body),
    onSuccess: async () => {
      stickToBottom.current = true;
      await queryClient.invalidateQueries({ queryKey: qk.thread(rideId, threadUserId) });
      await queryClient.invalidateQueries({ queryKey: qk.threads });
    },
    onError: (error) => toast.error('Message not sent', toUserMessage(error)),
  });

  const submit = (text = draft) => {
    const body = text.trim();
    if (!body || send.isPending) return;
    send.mutate(body, { onSuccess: () => setDraft('') });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;

  const ride = thread?.ride;
  const lastOwn = [...messages].reverse().find((m) => m.senderId === profile.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b px-3 py-3 sm:px-4">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => navigate('/messages')} aria-label="Back to conversations">
          <ArrowLeft />
        </Button>
        {counterpart ? (
          <>
            <UserAvatar name={counterpart.fullName} src={counterpart.avatarUrl} online={presence.online} />
            <div className="min-w-0 flex-1">
              <Link to={`/u/${counterpart.id}`} className="block truncate font-display text-[15px] font-bold leading-tight hover:underline">
                {counterpart.fullName}
              </Link>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title={presence.simulated ? 'Simulated presence in demo mode' : undefined}>
                <span className={cn('size-1.5 rounded-full', presence.online ? 'bg-brand-500' : 'bg-ink-300')} aria-hidden="true" />
                {presence.online ? 'Online' : 'Offline'}
                {presence.simulated && <span className="text-[10px] uppercase tracking-wide text-saffron-700">· demo</span>}
              </p>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <Skeleton className="h-4 w-32" />
          </div>
        )}
        {ride && (
          <Button asChild variant="outline" size="sm" className="hidden max-w-[16rem] sm:inline-flex">
            <Link to={`/rides/${ride.id}`} className="truncate">
              {ride.originName.replace(/ (Metro|Railway) Station| X Roads/, '')} → {ride.destinationName} · {formatDateLabel(ride.departAt)}, {formatTime(ride.departAt)}
            </Link>
          </Button>
        )}
      </header>

      <div
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4 sm:px-5"
        role="log"
        aria-live="polite"
        aria-label="Conversation"
      >
        {query.hasNextPage && (
          <div className="flex justify-center pb-3">
            <Button variant="outline" size="sm" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>
              Load earlier messages
            </Button>
          </div>
        )}
        {query.isPending && (
          <div className="space-y-3" role="status" aria-label="Loading messages">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="ml-auto h-10 w-1/2" />
            <Skeleton className="h-10 w-3/5" />
          </div>
        )}
        {!query.isPending && messages.length === 0 && counterpart && (
          <div className="mx-auto mt-10 max-w-sm text-center">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-4 font-display font-bold">Say hello to {counterpart.fullName.split(' ')[0]}</p>
            <p className="mt-1 text-sm text-muted-foreground">Confirm the pickup point or ask about timing. Messages are private to the two of you.</p>
          </div>
        )}
        {messages.map((message, index) => {
          const mine = message.senderId === profile.id;
          const previous = messages[index - 1];
          const newDay = !previous || !isSameLocalDay(previous.createdAt, message.createdAt);
          const seen = counterpart ? message.readBy.includes(counterpart.id) : false;
          return (
            <div key={message.id}>
              {newDay && (
                <p className="my-3 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-400">{formatDateLabel(message.createdAt)}</p>
              )}
              <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[82%] sm:max-w-[70%]', mine && 'items-end')}>
                  <p
                    className={cn(
                      'whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed shadow-xs',
                      mine ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md border bg-card text-foreground',
                    )}
                  >
                    {message.body}
                  </p>
                  <p className={cn('mt-1 flex items-center gap-1 px-1 text-[11px] text-muted-foreground', mine && 'justify-end')}>
                    {message.isAutoReply && <span className="rounded bg-saffron-100 px-1 py-px text-[10px] font-semibold uppercase text-saffron-700">Auto-reply · demo</span>}
                    <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                    {mine && (
                      <span className={cn('inline-flex items-center gap-0.5', seen && 'text-brand-600')} aria-label={seen ? 'Read' : 'Sent'}>
                        {seen ? <CheckCheck className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
                        {message.id === lastOwn?.id && <span>{seen ? 'Seen' : 'Sent'}</span>}
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <footer className="border-t bg-card px-3 pb-3 pt-2.5 sm:px-4">
        <div className="scrollbar-none -mx-1 mb-2 flex gap-2 overflow-x-auto px-1" aria-label="Quick replies">
          {QUICK_REPLIES.map((reply) => (
            <button
              key={reply}
              type="button"
              onClick={() => submit(reply)}
              disabled={send.isPending}
              className="shrink-0 rounded-full border bg-card px-3 py-1.5 text-[13px] font-medium text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {reply}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Message
          </label>
          <Textarea
            id="chat-input"
            rows={1}
            value={draft}
            maxLength={rideRules.messageMaxLength}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Write a message…"
            className="max-h-32 min-h-10 resize-none py-2"
          />
          <Button type="submit" size="icon" loading={send.isPending} disabled={!draft.trim()} aria-label="Send message">
            <SendHorizontal />
          </Button>
        </form>
        {draft.length > rideRules.messageMaxLength - 80 && (
          <p className="mt-1 text-right text-[11px] text-muted-foreground tabular-nums">
            {draft.length}/{rideRules.messageMaxLength}
          </p>
        )}
      </footer>
    </div>
  );
}
