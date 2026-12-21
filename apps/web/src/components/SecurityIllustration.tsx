import React from 'react';

/** Architectural Spatial masking schematic — matte white & charcoal planes with one ember-orange gate line */
export function SecurityIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 520 300"
      fill="none"
      className={className}
      aria-label="Client-side masking architecture diagram"
    >
      <rect width="520" height="300" rx="14" fill="#E7EAEE" />

      {/* Browser source plane */}
      <g>
        <rect x="28" y="42" width="192" height="216" rx="12" fill="#FFFFFF" stroke="rgba(20,22,26,0.1)" />
        <rect x="28" y="42" width="192" height="34" rx="12" fill="#F4F5F7" />
        <rect x="28" y="64" width="192" height="12" fill="#F4F5F7" />
        <circle cx="46" cy="59" r="3" fill="#CBD0D8" />
        <circle cx="58" cy="59" r="3" fill="#CBD0D8" />
        <circle cx="70" cy="59" r="3" fill="#CBD0D8" />
        <text x="44" y="100" fill="#68707C" fontSize="10" fontFamily="ui-monospace, monospace">Browser DOM</text>
        <rect x="44" y="114" width="160" height="28" rx="6" fill="#F4F5F7" stroke="rgba(20,22,26,0.08)" />
        <text x="54" y="132" fill="#4B505A" fontSize="10" fontFamily="ui-monospace, monospace">promo: LAUNCH20</text>
        <rect x="44" y="154" width="160" height="28" rx="6" fill="#1A1D22" />
        <text x="54" y="172" fill="#F2F3F5" fontSize="10" fontFamily="ui-monospace, monospace">password: ••••••••</text>
        <rect x="44" y="194" width="160" height="28" rx="6" fill="#1A1D22" />
        <text x="54" y="212" fill="#F2F3F5" fontSize="10" fontFamily="ui-monospace, monospace">card_cvc: •••</text>
        <text x="44" y="242" fill="#C8430D" fontSize="9.5" fontFamily="ui-monospace, monospace">scrubbed inside @bugsnap/sdk</text>
      </g>

      {/* Center ember gate plane */}
      <line x1="260" y1="28" x2="260" y2="272" stroke="#C8430D" strokeWidth="1.5" strokeDasharray="4 4" />
      <rect x="242" y="132" width="36" height="36" rx="10" fill="#181B20" />
      <path d="M255 150v-3.5a5 5 0 0 1 10 0V150" stroke="#F2F3F5" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="252" y="150" width="16" height="12" rx="3" fill="#E04F16" />

      {/* Stored payload plane */}
      <g>
        <rect x="300" y="42" width="192" height="216" rx="12" fill="#181B20" stroke="rgba(255,255,255,0.08)" />
        <text x="318" y="72" fill="#9CA3AF" fontSize="10" fontFamily="ui-monospace, monospace">Ingested Batch (SHA-256)</text>
        <line x1="318" y1="84" x2="474" y2="84" stroke="rgba(255,255,255,0.08)" />
        <text x="318" y="112" fill="#E5E7EB" fontSize="10" fontFamily="ui-monospace, monospace">consentGranted: true</text>
        <text x="318" y="136" fill="#E5E7EB" fontSize="10" fontFamily="ui-monospace, monospace">promo: &quot;LAUNCH20&quot;</text>
        <text x="318" y="164" fill="#F97316" fontSize="10" fontFamily="ui-monospace, monospace">password: &quot;[MASKED]&quot;</text>
        <text x="318" y="188" fill="#F97316" fontSize="10" fontFamily="ui-monospace, monospace">card_cvc: &quot;[MASKED]&quot;</text>
        <rect x="318" y="210" width="156" height="28" rx="6" fill="rgba(76,195,138,0.12)" stroke="rgba(76,195,138,0.28)" />
        <text x="330" y="228" fill="#4CC38A" fontSize="10" fontFamily="ui-monospace, monospace">verified · 0 secrets</text>
      </g>
    </svg>
  );
}
