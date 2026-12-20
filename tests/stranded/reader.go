// Read shared runtime vectors against the installed CLI.
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"reflect"
)

func main() {
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		panic(err)
	}
	var vectors []struct {
		Purl, Version string
		Expected      map[string]any
	}
	if err = json.Unmarshal(data, &vectors); err != nil {
		panic(err)
	}
	for _, v := range vectors {
		out, err := exec.Command("node", os.Args[2], "check", v.Purl+"@"+v.Version, "--json").Output()
		if exit, ok := err.(*exec.ExitError); err != nil && (!ok || exit.ExitCode() != 1) {
			panic(err)
		}
		var result map[string]any
		if err = json.Unmarshal(out, &result); err != nil {
			panic(err)
		}
		for _, key := range []string{"runtimeSupport", "runtimeStatus", "stranded"} {
			value, ok := result[key]
			want, present := v.Expected[key]
			if ok != present || !reflect.DeepEqual(value, want) {
				panic(v.Purl + " " + key)
			}
		}
	}
	fmt.Printf("Go verified %d runtime observations\n", len(vectors))
}
