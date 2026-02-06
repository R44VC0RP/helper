interface NavBarProps {
  currentPage: string;
  onNavigate: (page: string) => void;
}

const pages = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'issues', label: 'Issues' },
  { id: 'users', label: 'Users' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'config', label: 'Config' },
];

export default function NavBar({ currentPage, onNavigate }: NavBarProps) {
  return (
    <nav className="navbar">
      <span className="navbar-brand" onClick={() => onNavigate('dashboard')} style={{ cursor: 'pointer' }}>
        Issue Management
      </span>
      <div className="navbar-links">
        {pages.map((p) => (
          <button
            key={p.id}
            className={`navbar-link${currentPage === p.id ? ' active' : ''}`}
            onClick={() => onNavigate(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
