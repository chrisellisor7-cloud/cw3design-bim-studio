// Step 2, the adjacency graph: which rooms must open to which, how (a door or an opening), and why.
// required links must exist or the plan fails review; keep-aparts must never become a door or an
// opening; preferred links add to the score. Each link names the rule it serves.

export const DOOR = 3.0;   // 36 in doors wherever people walk (aging in place)
export const CLOSET = 2.5; // closet doors

const link = (a, b, kind, need, width, swingInto, reason) => ({ a, b, kind, need, width, swingInto, reason });

export function buildAdjacency() {
  return [
    link('Garage', 'Mudroom', 'door', 'required', DOOR, 'Mudroom', 'The garage opens into a service room, never a bedroom, dining or living room (A12).'),
    link('Mudroom', 'Kitchen', 'door', 'required', DOOR, 'Mudroom', 'Grocery route garage to mudroom to kitchen under 35 ft (meal test).'),
    link('Mudroom', 'Laundry', 'door', 'required', DOOR, 'Laundry', 'Laundry on the service side, off the mudroom.'),
    link('Pantry', 'Kitchen', 'door', 'required', DOOR, 'Pantry', '36 in pantry door for arms full of groceries (meal test).'),
    link('Kitchen', 'Dining', 'open', 'required', null, null, 'Kitchen and dining share an opening so the hot carry crosses no room (D6).'),
    link('Kitchen', 'Entry', 'open', 'required', 4.0, null, 'Leaving the house goes kitchen to entry without crossing a room (morning rush).'),
    link('Dining', 'Living', 'open', 'required', null, null, 'One open great room for the public zone.'),
    link('Entry', 'Hall', 'open', 'required', null, null, 'The hall starts at the entry: circulation before rooms.'),
    link('Living', 'Hall', 'open', 'preferred', 8.0, null, 'Living room reached from the hall without a door.'),
    link('Entry', 'Office', 'door', 'required', DOOR, 'Office', 'Flex room with a door off the entry, away from the bedroom hall.'),
    link('Hall', 'Bedroom 2', 'door', 'required', DOOR, 'Bedroom 2', 'Bedrooms open off the hall, never off another room (D11, A14).'),
    link('Hall', 'Bedroom 3', 'door', 'required', DOOR, 'Bedroom 3', 'Bedrooms open off the hall, never off another room (D11, A14).'),
    link('Hall', 'Hall Bath', 'door', 'required', DOOR, 'Hall Bath', 'The hall bath is reached without crossing a bedroom or a living space (A14).'),
    link('Hall', 'Primary Bedroom', 'door', 'required', DOOR, 'Primary Bedroom', 'The primary suite opens off the hall (D11).'),
    link('Primary Bedroom', 'Primary Bath', 'door', 'required', DOOR, 'Primary Bath', 'Ensuite (A14).'),
    link('Primary Bath', 'Primary Closet', 'door', 'required', DOOR, 'Primary Closet', 'Walk-in closet through the bath, 36 in so a crutch run has no pinch.'),
    link('Hall', 'Mech Closet', 'door', 'required', CLOSET, 'Mech Closet', 'Air handler reached from the hall; the door swings into the closet so the hall stays clear.'),
    // keep-aparts
    link('Living', 'Bedroom 2', 'none', 'avoid', null, null, 'A living room is never the way into a bedroom (D11).'),
    link('Living', 'Bedroom 3', 'none', 'avoid', null, null, 'A living room is never the way into a bedroom (D11).'),
    link('Living', 'Primary Bedroom', 'none', 'avoid', null, null, 'Privacy, and D11.'),
    link('Garage', 'Living', 'none', 'avoid', null, null, 'A12.'),
    link('Garage', 'Dining', 'none', 'avoid', null, null, 'A12.'),
    link('Garage', 'Office', 'none', 'avoid', null, null, 'A12: the garage opens into a service room only.'),
    link('Kitchen', 'Hall Bath', 'none', 'avoid', null, null, 'No bath door into the kitchen.'),
    link('Kitchen', 'Hall', 'none', 'avoid', null, null, 'The kitchen is not a hallway: the hot carry and the bedroom route stay apart.'),
    link('Dining', 'Hall', 'none', 'avoid', null, null, 'Dining is not a hallway.'),
  ];
}

export const linksBetween = (adj, a, b) => adj.filter((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
