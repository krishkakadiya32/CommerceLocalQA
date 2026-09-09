interface IssueGuidance {
  title: string;
  problem: string;
  consequence: string;
  steps: readonly string[];
}

const guidance: Record<string, IssueGuidance> = {
  'landmark-one-main': {
    title: 'The page needs a main content area',
    problem: 'The page does not expose a main landmark for its primary content.',
    consequence: 'Visitors using screen readers cannot jump directly to the main content.',
    steps: [
      'Wrap the primary content in a main element, separate from repeated navigation and the footer.',
      'Keep one visible main landmark for the current page.',
      'Check landmark navigation with a screen reader, then scan again.',
    ],
  },
  region: {
    title: 'Some content sits outside the page landmarks',
    problem: 'Content is not contained within a landmark such as main or navigation.',
    consequence: 'Visitors navigating by landmarks may miss this content.',
    steps: [
      'Place the content within the appropriate semantic area, such as main, nav, header, or footer.',
      'Name multiple landmarks of the same type when needed to distinguish their purpose.',
      'Check that all meaningful content can be found with a screen reader, then scan again.',
    ],
  },
  'frame-title': {
    title: 'Embedded content needs a name',
    problem: 'An embedded frame does not have a usable title.',
    consequence:
      'Visitors using a screen reader cannot identify the purpose of the embedded content.',
    steps: [
      'Give the iframe a title attribute that describes the embedded content, such as “Store location map”.',
      'Use distinct titles when several frames have different purposes.',
      'Check the announced frame name with a screen reader, then scan again.',
    ],
  },
  'meta-viewport': {
    title: 'The page restricts zooming',
    problem: 'The viewport settings limit how much visitors can enlarge the page.',
    consequence: 'People with low vision may be unable to make the content large enough to read.',
    steps: [
      'Remove user-scalable=no and maximum-scale restrictions from the viewport meta tag.',
      'Test that enlarged text and controls remain readable and usable without content being clipped.',
      'Test zooming in a mobile browser, then scan again.',
    ],
  },
  list: {
    title: 'A list has an invalid structure',
    problem: 'A list contains child elements that do not belong directly inside a list.',
    consequence:
      'Screen readers may announce the wrong number of items or an unclear list structure.',
    steps: [
      'Use li elements for the items directly inside a ul or ol.',
      'Place nested content, including nested lists, inside the appropriate list item.',
      'Check the announced list and item count with a screen reader, then scan again.',
    ],
  },
  'aria-required-attr': {
    title: 'A custom control is missing required information',
    problem:
      'A control has an accessibility role but is missing information required by that role.',
    consequence:
      'Assistive technology may not announce the control’s current value or state correctly.',
    steps: [
      'Prefer a native HTML control where it provides the behavior you need.',
      'For a custom control, consult the role guidance and provide its required ARIA properties. Keep those properties synchronized with the actual state.',
      'Test the control with keyboard and screen reader, then scan again.',
    ],
  },
  'image-alt': {
    title: 'An image needs a text alternative',
    problem: 'An image does not have a text alternative that describes its purpose.',
    consequence:
      'Visitors who cannot see the image may miss information or the purpose of an image link.',
    steps: [
      'Describe the information or purpose of the image in its alternative text.',
      'For a purely decorative image, use an empty alt attribute so screen readers skip it. For an image link, describe its destination or action.',
      'Check the description in context with a screen reader, then scan again.',
    ],
  },
  'button-name': {
    title: 'A button needs a clear name',
    problem: 'A button does not have a name that assistive technology can announce.',
    consequence:
      'Someone using a screen reader may not know what happens when they activate the button.',
    steps: [
      'Give the button visible text that describes its action, such as “Save changes”.',
      'If the button must use only an icon, provide an accessible name with aria-label. Include any visible wording in that name.',
      'Check that a screen reader announces the action, then scan again.',
    ],
  },
  'link-name': {
    title: 'A link needs a clear name',
    problem: 'A link does not have a name that assistive technology can announce.',
    consequence: 'Visitors using a screen reader may not be able to tell where the link goes.',
    steps: [
      'Add link text that describes the destination or purpose.',
      'For an image-only link, give the image alternative text describing the destination.',
      'Read the link in context with a screen reader, then scan again.',
    ],
  },
  label: {
    title: 'A form field needs a label',
    problem: 'A form control does not have a properly associated accessible label.',
    consequence:
      'Visitors may not know what information to enter or which option they are choosing.',
    steps: [
      'Add a visible label that explains what to enter or choose.',
      'Connect the label to the field using matching label for and input id values, or wrap the field in its label. Do not rely on placeholder text alone.',
      'Check that focusing the field announces its label, then scan again.',
    ],
  },
  'color-contrast': {
    title: 'Text is difficult to distinguish from its background',
    problem: 'Text and its background do not have enough contrast in the tested state.',
    consequence:
      'Visitors with low vision or color-vision differences may find the text hard to read.',
    steps: [
      'Adjust the text or background color to increase contrast.',
      'Aim for at least 4.5:1 for normal text, or 3:1 for large text (at least 24 CSS pixels, or about 18.7 CSS pixels when bold).',
      'Check actual backgrounds, including images and interactive states, then scan again. Some backgrounds need human evaluation.',
    ],
  },
  'document-title': {
    title: 'The page needs a descriptive title',
    problem: 'The page is missing a usable document title.',
    consequence:
      'Visitors may struggle to identify the page in browser tabs or when a screen reader announces it.',
    steps: [
      'Add a concise title describing this page in the document head.',
      'Use a distinct title for each page, with the page purpose before the website name.',
      'Check the browser tab after navigating to the page, then scan again.',
    ],
  },
  'html-has-lang': {
    title: 'The page needs its language declared',
    problem: 'The page does not declare its main language.',
    consequence: 'Screen readers may pronounce the content using the wrong language.',
    steps: [
      'Set the lang attribute on the html element to the language used by most of the page, such as en for English.',
      'Mark passages in a different language with their own lang attribute.',
      'Check pronunciation with a screen reader, then scan again.',
    ],
  },
  'heading-order': {
    title: 'Headings skip a level',
    problem: 'The heading sequence skips a level in the page structure.',
    consequence:
      'Visitors navigating by headings may find the relationship between sections confusing.',
    steps: [
      'Review the page outline and choose heading levels that reflect the structure of its sections.',
      'Use CSS to control appearance instead of selecting a heading level for its size.',
      'Check the heading outline with a screen reader, then scan again.',
    ],
  },
};

export function issueGuidance(issue: {
  axeRuleId: string;
  title?: string;
  description?: string;
}): IssueGuidance {
  return (
    guidance[issue.axeRuleId] ?? {
      title: issue.title || 'An accessibility issue needs review',
      problem: issue.description || 'The automated check found a potential barrier on this page.',
      consequence:
        'The effect depends on the affected content. Review the finding in context with someone familiar with accessibility.',
      steps: [
        'Use the affected page and technical evidence to locate the reported element.',
        'Consult the implementation guidance, when available, or ask an accessibility specialist to determine the appropriate change.',
        'Test the change with the relevant assistive technology and run another scan. A clear scan does not establish compliance.',
      ],
    }
  );
}
