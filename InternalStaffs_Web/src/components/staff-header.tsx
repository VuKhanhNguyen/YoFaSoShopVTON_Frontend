"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { StaffNotificationPopover } from "@/components/staff-notifications";
import { RoleSwitcher } from "@/components/role-switcher";
import { useAuth } from "@/lib/auth";

/** Header dùng chung cho các phân hệ nội bộ: logo, tiêu đề, chuông thông báo, widget đổi vai trò. */
export function StaffHeader({
  title,
  children,
  className = "",
  titleClassName = "text-[10px]",
}: {
  title: string;
  children?: ReactNode;
  className?: string;
  titleClassName?: string;
}) {
  const { user } = useAuth();
  return (
    <header
      className={`sticky top-0 z-40 flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface/95 px-4 py-2 backdrop-blur-xs ${className}`}
    >
      <Link href="/" className="flex items-center gap-2 transition-opacity hover:opacity-90">
        <Image
          src="/brand/logo.png"
          alt="YoFaSo Shop"
          width={110}
          height={36}
          className="h-8 w-auto object-contain"
          priority
        />
        <span className={`font-bold tracking-wide text-accent ${titleClassName}`}>{title}</span>
      </Link>
      {children}
      <div className="ml-auto flex items-center gap-2">
        {user && <StaffNotificationPopover role={user.role} />}
        <RoleSwitcher />
      </div>
    </header>
  );
}
