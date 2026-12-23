import { createRoot } from 'react-dom/client';
import '@/app/globals.css';
import Shell from '@/components/Shell';
import Home from '@/app/page';
import Finance from '@/app/finanzas/page';
import Food from '@/app/recipes/page';
import Control from '@/app/control/page';
import Settings from '@/app/settings/page';
import Recap from '@/app/repaso/[[...id]]/page';
import NotFound from '@/app/not-found';
import { usePathname } from 'next/navigation';
const pages: Record<string, () => React.ReactNode> = { '/': Home, '/finanzas': Finance, '/recipes': Food, '/control': Control, '/settings': Settings, '/repaso': Recap };
function Page() { const path = usePathname(); const first = `/${path.split('/')[1]}`; const P = pages[first] ?? NotFound; return <P key={first} />; }
createRoot(document.getElementById('app')!).render(<Shell><Page /></Shell>);
