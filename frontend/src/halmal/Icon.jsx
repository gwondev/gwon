const PATHS = {
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  send: "M12 19V5M5.5 11.5L12 5l6.5 6.5",
  stop: "M7 7h10v10H7z",
  photo: "M4 7.5h3l1.5-2h7l1.5 2h3v11H4zM12 16a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4z",
  copy: "M9 9h10v11H9zM5 15V4h10",
  check: "M5 12.5l4.5 4.5L19 7.5",
  pen: "M4 20l1-4L16.5 4.5l3 3L8 19z",
  phone: "M5 4h4l1.5 5-2.2 1.6a12 12 0 005.1 5.1L15 13.5l5 1.5v4a1.5 1.5 0 01-1.6 1.5C10.9 20 4 13.1 3.5 5.6A1.5 1.5 0 015 4z",
  mic: "M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM6 11.5a6 6 0 0012 0M12 17.5V21",
  sound: "M4 10v4h3.5L12 18V6L7.5 10zM15.5 9.5a3.5 3.5 0 010 5M18 7a7 7 0 010 10",
  mute: "M4 10v4h3.5L12 18V6L7.5 10zM16 10l4 4M20 10l-4 4",
  book: "M5 5.5A1.5 1.5 0 016.5 4H19v14H6.5A1.5 1.5 0 005 19.5zM5 19.5A1.5 1.5 0 006.5 21H19",
  sum: "M6 4h12v16H6zM9 8h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
  redo: "M4.5 12a7.5 7.5 0 112.2 5.3M4.5 12V7M4.5 12h5",
  chevron: "M7 10l5 5 5-5",
  trash: "M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13",
  box: "M4 8h16v12H4zM3 4h18v4H3zM10 12h4",
  chat: "M4 5h16v11H10l-5 4v-4H4z",
};

export default function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
