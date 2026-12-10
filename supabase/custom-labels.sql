-- เพิ่มช่องระบุ "ประเภท" และ "ที่เก็บ" แบบพิมพ์เองเมื่อผู้ใช้เลือก "อื่น ๆ"
alter table public.pantry_items
  add column if not exists custom_type text check (char_length(custom_type) <= 40),
  add column if not exists custom_location text check (char_length(custom_location) <= 40);
