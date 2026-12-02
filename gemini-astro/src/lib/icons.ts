// Stroke icon paths (24x24, stroke="currentColor") keyed by the icon names the
// admin panel stores for services.
const p = (d: string) => `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="${d}" />`;

export const serviceIcons: Record<string, string> = {
  code: p('M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4'),
  mobile: p('M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z'),
  software: p('M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z'),
  marketing: p('M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z') + p('M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z'),
  design: p(
    'M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01',
  ),
  maintenance:
    p(
      'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z',
    ) + p('M15 12a3 3 0 11-6 0 3 3 0 016 0z'),
  'shopping-cart': p('M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z'),
};

export const serviceIcon = (name: string): string => serviceIcons[name] ?? serviceIcons.code;

export const ARROW_PATH = 'M17 8l4 4m0 0l-4 4m4-4H3';
export const CHECK_PATH = 'M5 13l4 4L19 7';
