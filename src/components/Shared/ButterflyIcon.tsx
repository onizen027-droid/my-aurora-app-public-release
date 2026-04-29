type ButterflyIconProps = {
  className?: string;
};

export function ButterflyIcon({ className }: ButterflyIconProps) {
  return (
    <svg className={className} viewBox="0 0 56 32" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M28 15C25 7 17 3 10 5C6 6 4 9 4 13C4 18 9 21 16 21C21 21 25 19 28 15Z"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 18C24 19 20 22 18 26C17 29 19 30 22 29C26 28 29 24 30 19"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 15C29 17 30 19 30 22C30 25 29 28 28 30"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
      />
      <path
        d="M29 14C31 12 33 11 35 11C38 11 40 13 41 15"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M30 12C33 9 36 6 39 3"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
      />
      <path
        d="M29 13C31 9 31 5 29 2"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
      />
    </svg>
  );
}
