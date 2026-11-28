import React from 'react';

/** A positive home test strip, used by the day cell and the Calendar guide: two lines for ovulation (LH), a plus for pregnancy. */
export const TestStripIcon: React.FC<{ kind: 'ovulation' | 'pregnancy' } & React.SVGProps<SVGSVGElement>> = ({ kind, ...svgProps }) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" {...svgProps}>
        <rect x="2" y="7" width="20" height="10" rx="3" />
        <path d={kind === 'ovulation' ? 'M10 10v4M14 10v4' : 'M12 9.5v5M9.5 12h5'} />
    </svg>
);
