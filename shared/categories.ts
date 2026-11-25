/** Initial category taxonomy from the project brief. Seeded idempotently; fully editable afterwards. */
export const INITIAL_CATEGORIES: { name: string; slug: string; children: string[] }[] = [
  { name: 'Computers', slug: 'computers', children: ['Laptops', 'Desktops', 'All-in-Ones', 'Workstations', 'Mini PCs'] },
  {
    name: 'Accessories',
    slug: 'accessories',
    children: ['Keyboards', 'Mice', 'Monitors', 'Chargers', 'Batteries', 'Cooling Pads', 'Bags', 'Hubs', 'Webcams', 'Headsets'],
  },
  {
    name: 'Components',
    slug: 'components',
    children: ['RAM', 'SSD', 'HDD', 'Motherboards', 'CPUs', 'GPUs', 'Power Supplies', 'Cases'],
  },
  {
    name: 'Networking',
    slug: 'networking',
    children: ['Routers', 'Switches', 'Access Points', 'Cables', 'Wi-Fi Adapters', 'Modems'],
  },
  { name: 'Office', slug: 'office', children: ['Printers', 'Scanners', 'Toner', 'Ink', 'Projectors', 'UPS'] },
  {
    name: 'Communications',
    slug: 'communications',
    children: ['Phones', 'Tablets', 'Mobile Accessories', 'Communication Devices'],
  },
  {
    name: 'Software',
    slug: 'software',
    children: ['Business Software', 'Productivity', 'Licensed Software', 'Attendance & Time Management'],
  },
  {
    name: 'Other Electronics',
    slug: 'other-electronics',
    children: ['Power Banks', 'Sockets & Extensions', 'Storage Devices', 'Electronic Accessories'],
  },
];

/** Initial filterable attributes, linked to relevant top-level categories by the base seed. */
export const INITIAL_ATTRIBUTES: { key: string; name: string; categories: string[] }[] = [
  { key: 'ram', name: 'RAM', categories: ['computers', 'components', 'communications'] },
  { key: 'storage', name: 'Storage', categories: ['computers', 'components', 'communications', 'other-electronics'] },
  { key: 'cpu', name: 'Processor', categories: ['computers', 'components'] },
  { key: 'gpu', name: 'Graphics', categories: ['computers', 'components'] },
  { key: 'screen_size', name: 'Screen Size', categories: ['computers', 'accessories', 'communications'] },
  { key: 'os', name: 'Operating System', categories: ['computers', 'communications', 'software'] },
];

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180);
}

/** Child slugs are prefixed with the parent slug to avoid collisions (e.g. "accessories-chargers"). */
export function childSlug(parentSlug: string, childName: string): string {
  return `${parentSlug}-${slugify(childName)}`;
}
