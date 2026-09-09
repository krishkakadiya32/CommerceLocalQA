interface OverviewData {
  sites: { active: number; unverified: number };
  scans: { active: number; recentFailures: number; recentPartial: number };
  issues: { open: number; regressed: number; fixed: number };
}

export function WorkspaceOverview({ data }: { data: OverviewData }) {
  const priorities = [
    ...(data.sites.unverified
      ? [
          {
            title: `${data.sites.unverified} website${data.sites.unverified === 1 ? '' : 's'} awaiting verification`,
            detail: 'Confirm ownership to unlock scanning.',
            href: '#sites',
            action: 'Verify websites',
          },
        ]
      : []),
    ...(data.issues.regressed
      ? [
          {
            title: `${data.issues.regressed} problem${data.issues.regressed === 1 ? ' has' : 's have'} returned`,
            detail: 'A later scan detected a previously fixed problem.',
            href: '#issues',
            action: 'Review problems',
          },
        ]
      : []),
    ...(data.scans.recentFailures + data.scans.recentPartial
      ? [
          {
            title: 'Some recent scans need attention',
            detail: `${data.scans.recentFailures} failed and ${data.scans.recentPartial} partial scans in the last 30 days. Missing findings may reflect incomplete coverage.`,
            href: '#scans',
            action: 'Review scan coverage',
          },
        ]
      : []),
    ...(data.issues.open
      ? [
          {
            title: `${data.issues.open} open problem${data.issues.open === 1 ? '' : 's'}`,
            detail: 'Start with the most severe barriers and use the fix guidance.',
            href: '#issues',
            action: 'See what to fix',
          },
        ]
      : []),
  ];
  return (
    <section className="workspace-overview" aria-label="Workspace priorities">
      <h2>What needs attention</h2>
      {priorities.length ? (
        <ul className="attention-list">
          {priorities.map((item) => (
            <li key={item.title}>
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
              </div>
              <a href={item.href}>{item.action}</a>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {data.sites.active
            ? 'No open problems are currently recorded. Keep scanning after website changes and complete the human checks.'
            : 'Add a website, verify ownership, and run a scan to discover what needs fixing.'}
        </p>
      )}
      {data.sites.active ? (
        <>
          <dl className="overview-totals" aria-label="Organization summary">
            <div>
              <dt>Open problems</dt>
              <dd>{data.issues.open}</dd>
            </div>
            <div>
              <dt>Returned problems</dt>
              <dd>{data.issues.regressed}</dd>
            </div>
            <div>
              <dt>Tracked as fixed</dt>
              <dd>{data.issues.fixed}</dd>
            </div>
            <div>
              <dt>Scans in progress</dt>
              <dd>{data.scans.active}</dd>
            </div>
          </dl>
          <p className="human-review-reminder">
            Automation cannot evaluate every barrier.{' '}
            <a href="#manual-review">Continue human checks</a>
          </p>
        </>
      ) : null}
    </section>
  );
}
