import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Profile from "./Profile";
import { SHIPPING_ADDRESS_STORAGE_KEY } from "../../cart/addressFlow";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("../../../lib/ApiClient", () => ({
  default: { get: mocks.get, post: mocks.post },
  logoutSession: vi.fn(),
}));
vi.mock("../../../utils/toast", () => ({
  default: { success: mocks.success, error: mocks.error },
}));

describe("new address from cart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.get.mockImplementation((path) => Promise.resolve({
      data: path === "addresses/" ? [] : {},
    }));
    mocks.post.mockResolvedValue({ data: { id: 42 } });
  });

  it("opens the address form and returns to cart with the saved address selected", async () => {
    render(
      <MemoryRouter initialEntries={["/profile?add-address=1&returnTo=cart"]}>
        <Routes>
          <Route path="/profile" element={<Profile />} />
          <Route path="/checkout" element={<div>Cart destination</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Add New Address" })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Full Name"), { target: { value: "Test Customer" } });
    fireEvent.change(screen.getByPlaceholderText("Phone Number"), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByPlaceholderText("City"), { target: { value: "Kannur" } });
    fireEvent.change(screen.getByPlaceholderText("6-digit PIN code"), { target: { value: "670353" } });
    fireEvent.change(screen.getByPlaceholderText("Street Address"), { target: { value: "Main Road" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Address" }));

    await waitFor(() => expect(screen.getByText("Cart destination")).toBeInTheDocument());
    expect(localStorage.getItem(SHIPPING_ADDRESS_STORAGE_KEY)).toBe("42");
    expect(mocks.post).toHaveBeenCalledWith("addresses/", expect.objectContaining({
      full_name: "Test Customer",
      postal_code: "670353",
    }));
  });
});
