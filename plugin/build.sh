#!/usr/bin/env bash
# Rodar de dentro de plugin/ (caminhos relativos). Requer o .NET 10 SDK.
set -euo pipefail

echo "🔨 Compilando CSManagerPlugin..."

# Limpar builds anteriores
rm -rf bin obj publish

# Restaurar dependências
dotnet restore

# Build em Release
dotnet build -c Release --no-restore

# Publicar
dotnet publish -c Release --no-build -o ./publish

echo "✅ Build concluído! DLL em: ./publish/CSManagerPlugin.dll"
echo ""
echo "📋 Para instalar:"
echo "1. Copie ./publish/CSManagerPlugin.dll para game/csgo/addons/counterstrikesharp/plugins/CSManagerPlugin/"
echo "2. Reinicie o servidor"
