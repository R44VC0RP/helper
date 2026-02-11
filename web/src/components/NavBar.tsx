interface NavBarProps {
  currentPage: string;
  onNavigate: (page: string) => void;
}

const pages = [
  { id: "dashboard", label: "Dashboard" },
  { id: "issues", label: "Issues" },
  { id: "users", label: "Users" },
  { id: "approvals", label: "Approvals" },
  { id: "config", label: "Config" },
  { id: "docs", label: "Docs" },
];

export default function NavBar({ currentPage, onNavigate }: NavBarProps) {
  return (
    <div className="pill-nav-bar">
      <div className="pill-nav-header">
        <img
          src="/favicon.png"
          alt="Issue Management"
          className="pill-nav-logo"
        />
        <span className="pill-nav-title">Issue Management</span>
        <span className="pill-nav-version">v0.1.0</span>
      </div>
      <div className="pill-nav-tabs">
        {pages.map((p) => (
          <button
            key={p.id}
            className={`pill-tab${currentPage === p.id ? " active" : ""}`}
            onClick={() => onNavigate(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
