import { Component } from 'react';
import type { ReactNode } from 'react';
import { StartupErrorScreen } from './components/StartupErrorScreen.tsx';

type Props = { children: ReactNode };
type State = { hasError: boolean };

export class PreviewAppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <StartupErrorScreen
          title="Tend couldn’t start"
          message="Something went wrong while getting Tend ready. Reload this page to try again."
        />
      );
    }

    return this.props.children;
  }
}
