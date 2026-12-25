export function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      width="18"
      height="14"
      viewBox="0 0 18 14"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M1 7C2.9 3.3 5.5 1.5 9 1.5S15.1 3.3 17 7c-1.9 3.7-4.5 5.5-8 5.5S2.9 10.7 1 7Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <circle cx="9" cy="7" r="2.3" stroke="currentColor" strokeWidth="1.3" />
      {!visible ? (
        <path
          d="M2.5 1.5 15.5 12.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}
