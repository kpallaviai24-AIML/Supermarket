import React from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  metadata?: string[];
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  metadata,
  actions,
}) => {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
      <div className="space-y-1 min-w-0">
        {metadata && metadata.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            {metadata.map((item, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <span aria-hidden="true" className="text-slate-600">·</span>}
                <span className={idx === 0 ? 'font-medium text-sky-400' : ''}>{item}</span>
              </React.Fragment>
            ))}
          </div>
        )}
        <h2 className="font-display text-xl font-bold tracking-tight text-slate-50">
          {title}
        </h2>
        {description && (
          <p className="text-xs text-slate-400 max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};
