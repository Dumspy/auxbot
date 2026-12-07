{
  description = "Nodejs 22";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
  }:
    flake-utils.lib.eachDefaultSystem (
      system: let
        pkgs = import nixpkgs {inherit system;};
      in {
        devShells = {
          default = pkgs.mkShell rec {
            packages = with pkgs; [
              nodejs_22
              typescript
              typescript-language-server
              pnpm
              
              # Dependencies for yt-dlp and audio processing
              python3
              ffmpeg
              
              # Dependencies for protobuf/grpc
              protobuf
            ];
          };
        };
      }
    );
}
