import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        cream: "#FFF9F2",
        sakura: "#FF8FB1",
        "sakura-soft": "#FFE4EE",
        mint: "#63D8C0",
        "mint-soft": "#DFF8F1",
        sky: "#7BC4FF",
        "sky-soft": "#E3F3FF",
        lemon: "#FFD66B",
        "lemon-soft": "#FFF4D6",
        grape: "#A99BFF",
        "grape-soft": "#EFEBFF",
        ink: "#4A3F5C",
        "ink-soft": "#8C82A0",
      },
      fontFamily: {
        sans: ['"Nunito"', '"PingFang SC"', '"Microsoft YaHei"', "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 8px 0 0 rgba(74, 63, 92, 0.08)",
        pop: "0 12px 28px -8px rgba(255, 143, 177, 0.35)",
      },
      borderRadius: {
        "4xl": "2rem",
      },
    },
  },
  plugins: [],
};

export default config;
