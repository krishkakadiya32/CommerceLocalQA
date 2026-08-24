export const MANUAL_CHECKLIST_VERSION = 1 as const;

export const MANUAL_CHECKLIST = [
  [
    'alternative-text-quality',
    'content',
    'Meaningful alternative-text quality',
    'Review informative images in context and confirm alternative text communicates equivalent purpose without unnecessary repetition.',
  ],
  [
    'complex-keyboard-usability',
    'keyboard',
    'Keyboard usability of complex interactions',
    'Use only the keyboard to operate menus, dialogs, carousels, grids, and other complex controls without traps.',
  ],
  [
    'logical-focus-order',
    'keyboard',
    'Logical focus order',
    'Confirm focus follows a predictable order matching the visual and semantic reading sequence.',
  ],
  [
    'visible-focus',
    'keyboard',
    'Visible focus',
    'Confirm every interactive control has a clearly visible keyboard focus indicator in all states.',
  ],
  [
    'form-label-error-clarity',
    'forms',
    'Form label and error clarity',
    'Review labels, instructions, validation, and error recovery for clarity and programmatic association.',
  ],
  [
    'sensory-instructions',
    'content',
    'Instructions avoid sensory-only cues',
    'Confirm instructions do not rely only on color, shape, sound, visual location, or another sensory characteristic.',
  ],
  [
    'control-purpose',
    'content',
    'Meaningful link and button purpose',
    'Review links and controls in context so their purpose is understandable and repeated labels are distinguishable where needed.',
  ],
  [
    'heading-structure-quality',
    'structure',
    'Heading and content structure quality',
    'Confirm headings, regions, lists, and reading order accurately communicate the content hierarchy.',
  ],
  [
    'media-alternatives',
    'media',
    'Media captions, transcripts, and alternatives',
    'Review media for accurate captions, transcripts, audio description, and equivalent alternatives as applicable.',
  ],
  [
    'meaning-and-context',
    'content',
    'Content meaning and context',
    'Confirm wording, status messages, abbreviations, and contextual relationships remain understandable with assistive technology.',
  ],
  [
    'zoom-reflow',
    'visual',
    'Zoom and reflow usability',
    'Review increased text size and narrow viewports for loss, overlap, clipping, or inappropriate two-dimensional scrolling.',
  ],
  [
    'screen-reader-widgets',
    'assistive-technology',
    'Screen-reader interaction for complex widgets',
    'Test complex widgets with representative screen readers for name, role, state, instructions, changes, and operability.',
  ],
].map(([key, category, title, guidance]) => ({ key, category, title, guidance })) as ReadonlyArray<{
  key: string;
  category: string;
  title: string;
  guidance: string;
}>;
