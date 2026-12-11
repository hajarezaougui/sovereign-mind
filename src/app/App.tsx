import { AppProviders } from './providers/AppProviders';
import { Cockpit } from './layout/Cockpit';

export function App() {
  return (
    <AppProviders>
      <Cockpit />
    </AppProviders>
  );
}
