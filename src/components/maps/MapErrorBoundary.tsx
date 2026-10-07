import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  /** Called once when the map below throws, so the caller can step down to a simpler renderer. */
  onError: () => void;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * A third-party map must never take the page down with it. Google's scripts throw from inside effects
 * (for example when a key is rejected mid-draw); React would unmount the whole app on an uncaught
 * error, so the map lives behind this boundary instead and the caller swaps in a fallback.
 */
export class MapErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) console.warn('[SmartRide] map renderer failed, using a fallback', error, info.componentStack);
    this.props.onError();
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
