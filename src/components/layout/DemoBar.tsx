import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, FlaskConical, RotateCcw, UserRoundCog } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, useAuth } from '@/app/providers';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menus';
import { useToast } from '@/components/ui/toast';
import { toUserMessage } from '@/lib/errors';

/** Slim banner shown only on the local demo backend. Makes it impossible to mistake demo data for real data. */
export function DemoBar() {
  const api = useApi();
  const demo = api.demo;
  const { profile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);

  if (!demo) return null;

  const switchTo = async (personaId: string) => {
    try {
      await demo.signInAs(personaId);
      queryClient.clear();
      navigate('/dashboard');
    } catch (error) {
      toast.error('Could not switch account', toUserMessage(error));
    }
  };

  const reset = async () => {
    await demo.resetData();
    queryClient.clear();
    setConfirmReset(false);
    toast.success('Demo data reset', 'Fresh sample members, rides and ratings are loaded.');
    navigate('/dashboard');
  };

  return (
    <>
      <div className="flex items-center justify-between gap-3 bg-ink-900 px-4 py-1.5 text-xs text-white/85">
        <p className="flex min-w-0 items-center gap-2">
          <FlaskConical className="size-3.5 shrink-0 text-saffron-300" aria-hidden="true" />
          <span className="truncate">
            <strong className="font-semibold text-white">Demo mode</strong>
            <span className="hidden sm:inline"> — sample data lives in this browser only</span>
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-white hover:bg-white/10 hover:text-white">
                <UserRoundCog /> Switch demo user <ChevronDown className="!size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72">
              <DropdownMenuLabel>Demo accounts</DropdownMenuLabel>
              {demo.personas.map((persona) => (
                <DropdownMenuItem key={persona.id} onSelect={() => void switchTo(persona.id)} className="flex-col items-start gap-0.5">
                  <span className="font-medium">
                    {persona.label}
                    {profile?.id === persona.userId && <span className="ml-2 text-xs text-brand-700">· you</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">{persona.description}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setConfirmReset(true)}>
                <RotateCcw /> Reset demo data
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset demo data?</DialogTitle>
            <DialogDescription>
              This clears everything stored in this browser — accounts you created, rides, messages and ratings — and reloads the original sample data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void reset()}>
              Reset everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
