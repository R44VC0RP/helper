import { useState } from 'react';
import NavBar from './components/NavBar';
import Dashboard from './pages/Dashboard';
import Issues from './pages/Issues';
import Users from './pages/Users';
import Approvals from './pages/Approvals';
import Config from './pages/Config';

function App() {
  const [currentPage, setCurrentPage] = useState('dashboard');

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
      default:
        return <Dashboard />;
    }
  };

  return (
    <>
      <NavBar currentPage={currentPage} onNavigate={setCurrentPage} />
      {renderPage()}
    </>
  );
}

export default App;
