// Step 2, the adjacency graph: which rooms must open to which, how (a door or an opening), and why.
// required links must exist or the plan fails review; keep-aparts must never become a door or an
// opening; preferred links add to the score. Each link names the rule it serves.

export const DOOR = 3.0;   // 36 in doors wherever people walk (aging in place)
export const CLOSET = 2.5; // closet doors

const link = (a, b, kind, need, width, swingInto, reason) => ({ a, b, kind, need, width, swingInto, reason });

export function buildAdjacency(stories = 1) {
  if (stories === 2) return twoStoryAdjacency();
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

/**
 * The two-story house. Two ways in (Chris, 2026-12-02): the family through the garage, mudroom and
 * kitchen; guests through the front door to the foyer, then the hall to the great room. The stair
 * opens off the hall; upstairs every room opens off the upper hall.
 */
function twoStoryAdjacency() {
  return [
    // Main floor
    link('Garage', 'Mudroom', 'door', 'required', DOOR, 'Mudroom', 'Family entry: the garage opens into a service room, never a bedroom, dining or living room (A12).'),
    link('Mudroom', 'Laundry', 'door', 'required', DOOR, 'Laundry', 'Laundry off the mudroom on the main floor (Chris 2026-12-02).'),
    link('Mudroom', 'Pantry', 'open', 'required', 3.0, null, 'Family entry: garage to mudroom, then through a walk-through pantry to the kitchen, dropping groceries on the way (Chris 2026-12-02; meal test grocery route). A 36 in cased opening: in the 4 ft pantry beside the back hall a swinging door leaves no wall for shelves.'),
    link('Pantry', 'Kitchen', 'open', 'required', 3.0, null, 'Walk-through pantry: a 36 in cased opening to the kitchen, so the door swings leave room for shelves (meal test).'),
    link('Mudroom', 'Back Hall', 'open', 'required', 3.0, null, 'Back hall beside the pantry: the family leaves the kitchen for the garage without walking through the pantry (Chris 2026-12-09; morning rush).'),
    link('Back Hall', 'Kitchen', 'open', 'required', 3.0, null, 'Back hall opens to the kitchen with a 36 in cased opening (Chris 2026-12-09).'),
    link('Kitchen', 'Dining', 'open', 'required', null, null, 'Kitchen and dining share an opening so the hot carry crosses no room (D6).'),
    link('Dining', 'Living', 'open', 'required', null, null, 'One open great room for the public zone.'),
    link('Entry', 'Hall', 'open', 'required', null, null, 'Guest entry: the hall starts at the foyer, circulation before rooms.'),
    link('Hall', 'Living', 'open', 'required', 6.0, null, 'Guest entry: foyer to hall to the great room, passing no private door (Chris 2026-12-02).'),
    link('Hall', 'Dining', 'open', 'required', 4.0, null, 'A second way from the hall into the great room, so the living room is never the only way to the kitchen (D11).'),
    link('Stair', 'Hall', 'open', 'required', null, null, 'The stair opens off the hall, with 36 in of clear floor at its foot (IRC R311.7.6).'),
    link('Hall', 'Office', 'door', 'required', DOOR, 'Office', 'Flex room with a door off the hall.'),
    link('Hall', 'Powder', 'door', 'required', DOOR, 'Powder', 'Powder room for guests off the back hall, out of sight of the front door (Chris 2026-12-02).'),
    link('Entry', 'Powder', 'none', 'avoid', null, null, 'No bathroom as you walk in (Chris 2026-12-02).'),
    link('Entry', 'Laundry', 'none', 'avoid', null, null, 'The laundry opens off the mudroom, not the foyer.'),
    // Upstairs
    link('Stairwell', 'Upper Hall', 'open', 'required', null, null, 'The stair arrives on the upper hall, with 36 in of clear floor at its top (IRC R311.7.6).'),
    link('Upper Hall', 'Bedroom 2', 'door', 'required', DOOR, 'Bedroom 2', 'Bedrooms open off the hall, never off another room (D11, A14).'),
    link('Upper Hall', 'Bedroom 3', 'door', 'required', DOOR, 'Bedroom 3', 'Bedrooms open off the hall, never off another room (D11, A14).'),
    link('Upper Hall', 'Hall Bath', 'door', 'required', DOOR, 'Hall Bath', 'The hall bath is reached without crossing a bedroom (A14).'),
    link('Upper Hall', 'Primary Bedroom', 'door', 'required', DOOR, 'Primary Bedroom', 'The primary suite opens off the hall (D11).'),
    link('Upper Hall', 'Mech Closet', 'door', 'required', CLOSET, 'Mech Closet', 'Air handler reached from the hall; the door swings into the closet.'),
    link('Upper Hall', 'Loft', 'open', 'required', 6.0, null, 'The loft opens to the upper hall.'),
    link('Primary Bedroom', 'Primary Bath', 'door', 'required', DOOR, 'Primary Bath', 'Ensuite (A14).'),
    link('Primary Bath', 'Primary Closet', 'door', 'required', DOOR, 'Primary Closet', 'Walk-in closet through the bath, 36 in.'),
    // keep-aparts
    link('Garage', 'Living', 'none', 'avoid', null, null, 'A12.'),
    link('Garage', 'Dining', 'none', 'avoid', null, null, 'A12.'),
    link('Garage', 'Kitchen', 'none', 'avoid', null, null, 'A12: the family comes in through the mudroom.'),
    link('Kitchen', 'Powder', 'none', 'avoid', null, null, 'No bath door into the kitchen.'),
    link('Kitchen', 'Hall', 'none', 'avoid', null, null, 'The kitchen is not a hallway.'),
    link('Loft', 'Bedroom 2', 'none', 'avoid', null, null, 'Bedrooms open off the hall, not the loft (D11).'),
    link('Loft', 'Bedroom 3', 'none', 'avoid', null, null, 'Bedrooms open off the hall, not the loft (D11).'),
    link('Loft', 'Primary Bedroom', 'none', 'avoid', null, null, 'Privacy, and D11.'),
  ];
}
