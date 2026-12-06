import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyProfile } from "@/lib/demo-data";
import { ProfilePage } from "@/routes/profile";

const mocks = vi.hoisted(() => ({ updateProfile: vi.fn() }));
vi.mock("@/lib/store", () => ({
  API: "http://localhost:3000",
  signOut: vi.fn(),
  connectTelegram: vi.fn(),
  EXTENSION: { file: "Lurk-Extension.zip", version: "test" },
  useStore: () => ({
    profile: { ...emptyProfile, retailers: ["IKEA"] },
    loaded: true,
    error: null,
    updateProfile: mocks.updateProfile,
    items: [],
    onAuthChange: vi.fn(),
    rejectLearned: vi.fn(),
    refreshLearned: vi.fn(),
  }),
}));
vi.mock("@/components/lurk/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

afterEach(cleanup);
beforeEach(() => {
  mocks.updateProfile.mockReset();
});

describe("Profile settings", () => {
  it("updates the budget currency immediately and saves the region", async () => {
    mocks.updateProfile.mockResolvedValue(undefined);
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "Germany" } });
    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "EUR" } });
    expect(screen.getByText("EUR", { selector: "span" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({ country: "Germany", currency: "EUR" }),
      ),
    );
  });

  it("discards region changes along with budget edits", () => {
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "USD" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByLabelText("Currency")).toHaveValue("HUF");
    expect(screen.getByText("HUF", { selector: "span" })).toBeInTheDocument();
  });

  it("rejects fractional budgets before a request is made", () => {
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Monthly shopping budget"), {
      target: { value: "12.5" },
    });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByText(/Enter a whole amount/)).toBeInTheDocument();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("rejects duplicate shops without silently removing the input", () => {
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Retailer name"), { target: { value: " ikea " } });
    fireEvent.click(screen.getByRole("button", { name: "Add retailer" }));
    expect(screen.getByRole("alert")).toHaveTextContent("already on your list");
    expect(screen.getByLabelText("Retailer name")).toHaveValue(" ikea ");
  });

  it("keeps edits after a failed save and allows retrying", async () => {
    mocks.updateProfile.mockRejectedValue(new Error("Offline"));
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Monthly shopping budget"), {
      target: { value: "25000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText(/Couldn't save your changes/);
    expect(screen.getByLabelText("Monthly shopping budget")).toHaveValue("25000");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("sends budget and selected preferences together only on save", async () => {
    mocks.updateProfile.mockResolvedValue(undefined);
    render(<ProfilePage />);
    fireEvent.change(screen.getByLabelText("Monthly shopping budget"), {
      target: { value: "25000" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Free returns/ }));
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateProfile).toHaveBeenCalledWith({
        monthlyBudget: 25000,
        country: "Hungary",
        currency: "HUF",
        language: "English",
        preferences: ["Free returns"],
        retailers: ["IKEA"],
      }),
    );
  });
});
