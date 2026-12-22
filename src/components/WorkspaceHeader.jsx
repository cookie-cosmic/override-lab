import React from 'react'
export default function WorkspaceHeader({ eyebrow, title, description, children }) {
 return <header className="workspace-header"><div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2>{description && <p>{description}</p>}</div>{children && <div className="workspace-actions">{children}</div>}</header>
}
