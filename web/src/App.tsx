import { useQueryState, parseAsStringLiteral } from 'nuqs';
import NavBar from './components/NavBar';
import Dashboard from './pages/Dashboard';
import Issues from './pages/Issues';
import Users from './pages/Users';
import Approvals from './pages/Approvals';
import Config from './pages/Config';
import Docs from './pages/Docs';

const pages = ['dashboard', 'issues', 'users', 'approvals', 'config', 'docs'] as const;

function App() {
  const [currentPage, setCurrentPage] = useQueryState(
    'page',
    parseAsStringLiteral([...pages]).withDefault('dashboard').withOptions({ history: 'push' })
  );

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <Dashboard />;
      case 'issues':
        return <Issues />;
      case 'users':
        return <Users />;
      case 'approvals':
        return <Approvals />;
      case 'config':
        return <Config />;
      case 'docs':
        return <Docs />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <>
      <NavBar currentPage={currentPage} onNavigate={(p) => setCurrentPage(p as typeof pages[number])} />
      {renderPage()}
    </>
  );
}

export default App;
