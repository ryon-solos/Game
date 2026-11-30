// What the Epic graphics setting downloads. Every asset is Creative Commons 0 (public domain) from Poly Haven
// (https://polyhaven.com), fetched from the CC0 mirrors at https://github.com/zuujis-cc0 because that is
// what this project's build machines can reach. scripts/fetch-epic-assets.mjs turns them into
// public/assets/epic/ (small WebP textures, meshopt-compressed .glb models) and writes the credits.

const M = 'polyhaven-models-';
// name: [mirror repo, Poly Haven id, options]  options: tex = texture size (px), tris = simplify above this many triangles,
// keep = only the parts whose node name matches this pattern
export const MODELS = {
  // furniture
  GothicBed_01: [M + 'furniture', 'GothicBed_01', { tris: 7000, tex: 1024 }],
  old_bed_frame: [M + 'furniture', 'old_bed_frame', { tris: 3500 }],
  Sofa_01: [M + 'furniture', 'Sofa_01', { tex: 1024 }],
  sofa_02: [M + 'furniture', 'sofa_02'],
  sofa_03: [M + 'furniture', 'sofa_03'],
  ArmChair_01: [M + 'furniture', 'ArmChair_01'],
  GreenChair_01: [M + 'furniture', 'GreenChair_01'],
  Rockingchair_01: [M + 'furniture', 'Rockingchair_01', { tris: 3500 }],
  modern_arm_chair_01: [M + 'furniture', 'modern_arm_chair_01'],
  gothic_coffee_table: [M + 'furniture', 'gothic_coffee_table'],
  industrial_coffee_table: [M + 'furniture', 'industrial_coffee_table', { tris: 2500 }],
  wooden_table_02: [M + 'furniture', 'wooden_table_02'],
  painted_wooden_table: [M + 'furniture', 'painted_wooden_table'],
  dining_chair_02: [M + 'furniture', 'dining_chair_02', { tris: 3000 }],
  WoodenChair_01: [M + 'furniture', 'WoodenChair_01'],
  painted_wooden_chair_02: [M + 'furniture', 'painted_wooden_chair_02', { tris: 3000 }],
  round_wooden_table_01: [M + 'furniture', 'round_wooden_table_01'],
  wooden_stool_01: [M + 'furniture', 'wooden_stool_01'],
  painted_wooden_stool: [M + 'furniture', 'painted_wooden_stool'],
  Shelf_01: [M + 'furniture', 'Shelf_01'],
  steel_frame_shelves_02: [M + 'furniture', 'steel_frame_shelves_02'],
  worn_metal_rack: [M + 'furniture', 'worn_metal_rack'],
  painted_wooden_shelves: [M + 'furniture', 'painted_wooden_shelves'],
  wooden_bookshelf_worn: [M + 'furniture', 'wooden_bookshelf_worn', { tris: 4000 }],
  vintage_cabinet_01: [M + 'furniture', 'vintage_cabinet_01', { tris: 5000 }],
  GothicCommode_01: [M + 'furniture', 'GothicCommode_01'],
  painted_wooden_cabinet: [M + 'furniture', 'painted_wooden_cabinet'],
  ClassicNightstand_01: [M + 'furniture', 'ClassicNightstand_01'],
  painted_wooden_nightstand: [M + 'furniture', 'painted_wooden_nightstand'],
  SchoolDesk_01: [M + 'furniture', 'SchoolDesk_01'],
  small_wooden_table_01: [M + 'furniture', 'small_wooden_table_01'],
  SchoolChair_01: [M + 'furniture', 'SchoolChair_01'],
  // in the flats
  Television_01: [M + 'electronics-and-appliances', 'Television_01'],
  television_02: [M + 'electronics-and-appliances', 'television_02'],
  vintage_grandfather_clock_01: [M + 'electronics-and-appliances', 'vintage_grandfather_clock_01'],
  wheelchair_01: [M + 'apparel-and-personal-items', 'wheelchair_01'],
  hanging_picture_frame_01: [M + 'decor-and-art', 'hanging_picture_frame_01', { tris: 800 }],
  hanging_picture_frame_02: [M + 'decor-and-art', 'hanging_picture_frame_02', { tris: 800 }],
  fancy_picture_frame_01: [M + 'decor-and-art', 'fancy_picture_frame_01', { tris: 800 }],
  ornate_mirror_01: [M + 'decor-and-art', 'ornate_mirror_01', { tris: 2000 }],
  Chandelier_02: [M + 'lighting', 'Chandelier_02', { tris: 4000 }],
  // storage and clutter
  wooden_crate_01: [M + 'containers-and-storage', 'wooden_crate_01', { tris: 1200 }],
  wooden_crate_02: [M + 'containers-and-storage', 'wooden_crate_02', { tris: 1200 }],
  cardboard_box_01: [M + 'containers-and-storage', 'cardboard_box_01', { tris: 400 }],
  wine_barrel_01: [M + 'containers-and-storage', 'wine_barrel_01', { tris: 3000 }],
  barrel_03: [M + 'containers-and-storage', 'barrel_03', { tris: 1200 }],
  Barrel_01: [M + 'containers-and-storage', 'Barrel_01', { tris: 1500 }],
  metal_trash_can: [M + 'containers-and-storage', 'metal_trash_can', { tris: 5000 }],
  trashbag: [M + 'containers-and-storage', 'trashbag', { tris: 1500 }],
  // small things left lying about in the flats (Epic adds them along the walls)
  vintage_suitcase: [M + 'apparel-and-personal-items', 'vintage_suitcase', { tris: 1500 }],
  old_gas_mask: [M + 'apparel-and-personal-items', 'old_gas_mask', { tris: 2000 }],
  vintage_crutches_01: [M + 'apparel-and-personal-items', 'vintage_crutches_01', { tris: 1500 }],
  rubber_boots: [M + 'apparel-and-personal-items', 'rubber_boots', { tris: 1500 }],
  medical_box: [M + 'apparel-and-personal-items', 'medical_box', { tris: 1000 }],
  wooden_bucket_01: [M + 'containers-and-storage', 'wooden_bucket_01', { tris: 1200 }],
  metal_jerrycan: [M + 'containers-and-storage', 'metal_jerrycan', { tris: 1200 }],
  wine_bottles_01: [M + 'food-and-kitchen', 'wine_bottles_01', { tris: 1500 }],
  russian_food_cans_01: [M + 'food-and-kitchen', 'russian_food_cans_01', { tris: 1200 }],
  antique_ceramic_vase_01: [M + 'decor-and-art', 'antique_ceramic_vase_01', { tris: 1200 }],
  standing_picture_frame_01: [M + 'decor-and-art', 'standing_picture_frame_01', { tris: 600 }],
  mantel_clock_01: [M + 'electronics-and-appliances', 'mantel_clock_01', { tris: 1500 }],
  Camera_01: [M + 'electronics-and-appliances', 'Camera_01', { tris: 1500 }],
  // the street
  street_lamp_01: [M + 'lighting', 'street_lamp_01', { tris: 9000, tex: 1024 }],
  covered_car: [M + 'vehicles-and-transport', 'covered_car', { tris: 12000, tex: 1024 }],
  fire_hydrant: [M + 'industrial-and-infrastructure', 'fire_hydrant', { tris: 4000, keep: '_aged$' }],   // (the set has a clean one and an old one)
  concrete_road_barrier: [M + 'industrial-and-infrastructure', 'concrete_road_barrier', { tris: 3000 }],
  exterior_aircon_unit: [M + 'industrial-and-infrastructure', 'exterior_aircon_unit', { tris: 3000, keep: '_rusted$' }],
  // in your hands
  small_plastic_torch: [M + 'lighting', 'small_plastic_torch', { tris: 12000, tex: 1024 }],
  service_pistol: [M + 'weapons', 'service_pistol', { tris: 12000, tex: 1024, keep: '_a$' }],   // the set has two guns and loose magazines
};

const T = 'polyhaven-textures-';
// material key in the game -> [mirror repo, Poly Haven id, metres one tile covers]
export const TEXTURES = {
  brick: [T + 'brick-and-block', 'brick_wall_001', 2.0],
  brick2: [T + 'brick-and-block', 'brick_wall_10', 2.0],
  brick3: [T + 'brick-and-block', 'brick_wall_006', 2.0],
  stucco1: [T + 'concrete-2', 'grey_plaster_02', 3.0],
  stucco2: [T + 'concrete', 'blue_plaster_weathered', 3.0],
  stucco3: [T + 'concrete-2', 'peeling_painted_wall', 3.0],
  panel: [T + 'concrete', 'concrete_slab_wall', 3.0],
  concrete: [T + 'concrete', 'concrete_wall_006', 3.0],
  stone: [T + 'concrete', 'concrete_wall_008', 2.4],
  walk: [T + 'brick-and-block-2', 'concrete_pavement', 2.4],
  roof: [T + 'concrete', 'concrete_floor_02', 3.5],
  asphalt: [T + 'asphalt-and-bitumen', 'asphalt_02', 4.0],
  floorwood: [T + 'wood-2', 'old_wooden_floor_02', 2.2],
  floorwood2: [T + 'wood-2', 'old_wood_floor', 2.2],
  floortile: [T + 'ceramic', 'worn_tile_floor', 1.6],
  lino: [T + 'ceramic', 'dirty_tiles', 1.6],
  carpet: [T + 'textiles-and-leather', 'dirty_carpet', 1.6],
  ceil: [T + 'concrete', 'ceiling_interior', 2.5],
  plaster: [T + 'concrete-2', 'painted_plaster_wall', 2.0],       // relief under the wallpapers
  damaged: [T + 'concrete-2', 'damaged_plaster', 2.4],
  wood: [T + 'wood-2', 'kitchen_wood', 1.2],
  wooddark: [T + 'wood', 'dark_wood', 1.2],
  trimw: [T + 'wood', 'distressed_painted_planks', 1.4],
  metal: [T + 'metal', 'metal_plate', 1.2],
  rust: [T + 'metal', 'rusty_metal_02', 1.6],
};

export const HDRI = ['polyhaven-hdris-streets-and-town', 'cobblestone_street_night'];
