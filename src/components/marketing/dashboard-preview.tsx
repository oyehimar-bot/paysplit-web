import Image from "next/image";
import preview from "../../../public/dashboard-preview.webp";

/** Figma's laptop on the landing page: our own dashboard with sample data. Decoration only, and hidden where it wouldn't fit. */
export function DashboardPreview() {
  return (
    <div aria-hidden="true" className="pointer-events-none hidden min-w-0 flex-1 [perspective:1600px] select-none lg:block">
      <div className="w-full [transform:rotateY(-12deg)_rotateX(4deg)_rotateZ(-2deg)]">
        <div className="rounded-t-(--radius-xl) border border-[rgb(255_255_255/0.2)] bg-[rgb(10_10_10)] p-3 shadow-(--shadow-lg)">
          <Image src={preview} alt="" priority unoptimized className="h-auto w-full rounded-(--radius-md)" />
        </div>
        <div className="-mx-6 h-4 rounded-b-(--radius-xl) bg-[linear-gradient(to_bottom,rgb(120_125_130),rgb(45_48_52))]" />
      </div>
    </div>
  );
}
