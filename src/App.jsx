import { useEffect } from 'react';
import { RouterProvider, useRouter } from './router.jsx';
import Home from './site/Home.jsx';
import Download from './site/Download.jsx';
import Membership from './site/Membership.jsx';
import Mastering from './site/Mastering.jsx';


const TITLES = {
  '/': 'Velstave — A Free Desktop Music Studio',
  '/features': 'Everything is free — Velstave',
  '/download': 'Download Velstave',
  '/mastering': 'Mastering — Velstave',
};

function Routes() {
  const { path } = useRouter();
  useEffect(() => {
    document.title = TITLES[path] || TITLES['/'];
  }, [path]);
  switch (path) {
    case '/features':
      return <Membership />;
    // The studio is the desktop app now; old links to the browser studio
    // land on the download page instead of a dead end.
    case '/studio':
    case '/download':
      return <Download />;
    case '/mastering':
      return <Mastering />;
    default:
      return <Home />;
  }
}

export default function App() {
  return (
    <RouterProvider>
      <Routes />
    </RouterProvider>
  );
}
