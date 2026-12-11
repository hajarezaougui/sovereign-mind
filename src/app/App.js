import { jsx as _jsx } from "react/jsx-runtime";
import { AppProviders } from './providers/AppProviders';
import { Cockpit } from './layout/Cockpit';
export function App() {
    return (_jsx(AppProviders, { children: _jsx(Cockpit, {}) }));
}
