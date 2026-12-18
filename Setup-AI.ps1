# Windows x64. Run in the app folder. 在应用目录运行。模型可选。
param([switch]$Model)
$ErrorActionPreference='Stop'
$base=$PSScriptRoot
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
function Get-VerifiedAsset($url,$expected,$path){
 if(Test-Path -LiteralPath $path){throw "Already exists / 文件已存在 $path"}
 $temp="$path.$([guid]::NewGuid()).download"
 try{
 & curl.exe -q --proto '=https' --proto-redir '=https' -fL --retry 2 --output $temp $url
 if($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $expected){throw 'Download or digest failed / 下载或校验失败'}
 [IO.File]::Move($temp,$path)
 }finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
}
$dest=Join-Path $base 'runtime'
if(!(Test-Path -LiteralPath $dest)){
 $tag='b13435'
 $tmp=Join-Path $base ([guid]::NewGuid().ToString()+'.zip')
 Get-VerifiedAsset "https://github.com/ggml-org/llama.cpp/releases/download/$tag/llama-$tag-bin-win-vulkan-x64.zip" '3944d9c22ea564b768eff65086dd701686912b9d4c4f88306dff6fe9c35fffc4' $tmp
 Expand-Archive -LiteralPath $tmp -DestinationPath $dest
 Remove-Item -LiteralPath $tmp
}
if($Model){
 $folder=Join-Path $base 'models'
 [IO.Directory]::CreateDirectory($folder)|Out-Null
 Get-VerifiedAsset 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf' '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5' (Join-Path $folder 'Qwen3-4B-Q4_K_M.gguf')
}
Write-Host 'Ready / 就绪'
